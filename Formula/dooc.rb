class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.29"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.29/dooc-darwin-arm64.tar.gz"
      sha256 "9e5dc1306a76be298d5b2fcdf4547ba783965a6b011d3e857eeda518bb1c97d2"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.29/dooc-darwin-x64.tar.gz"
      sha256 "185fdc809fe446074ffbe1f22488e78808aae6619ef6812401d58874ca6781f1"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.29/dooc-linux-arm64.tar.gz"
      sha256 "352ea319ab987f3d4a7ca43a55dbd31e56154a2128e43726956ef265f321efde"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.29/dooc-linux-x64.tar.gz"
      sha256 "5a07f9af48d5c45a29e71a0b4a2a4c45dac8880a3ae96d8125a15851be421b4b"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
