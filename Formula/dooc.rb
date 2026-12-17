class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.44"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.44/dooc-darwin-arm64.tar.gz"
      sha256 "2caacb437bf02f693d8aac75f7e1722e1cd50a22660ba2734479fe22805868e3"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.44/dooc-darwin-x64.tar.gz"
      sha256 "eb28e3ca078cc8a4e40e25aed5c3908970964c9f696ba7e03f60602b556bb310"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.44/dooc-linux-arm64.tar.gz"
      sha256 "01cce59b2ef1f22dca859aad8509cd2df7acf107f02f57a62f32b21a75a418a5"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.44/dooc-linux-x64.tar.gz"
      sha256 "688b6076be2d48530a9ad4ef4fbc1545b23e7c40f1cf1eefa8e1df9d1735ab59"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
