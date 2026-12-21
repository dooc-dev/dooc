class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.54"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.54/dooc-darwin-arm64.tar.gz"
      sha256 "67ca8282f3c47af381f91dc2f87755c5338d9329521cfbf86d5fed7673252b38"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.54/dooc-darwin-x64.tar.gz"
      sha256 "6609d46088136156874aefb3ca5efe3c3bea8242a58ab723945e2dd1d0f864d7"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.54/dooc-linux-arm64.tar.gz"
      sha256 "289e9a9696a428bdd4ac8fef1c541482986437ea6b63d5296aadebbe99b8eed0"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.54/dooc-linux-x64.tar.gz"
      sha256 "8680cfa5f9754ad028186103ef923482190b99bb6d5ae9122c36b15f2143daa9"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
